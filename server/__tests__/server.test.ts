import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import { STRINGS } from '../../apps/web/src/strings/en';
import { createMeanwhileServer } from '../../server';
import { addWorkingDays, VirtualClock } from '../../server/clock';
import { evaluateSafety } from '../../server/safety';
import { SnAdapter } from '../../server/snAdapter';
import { containsHealthTerms, sanitizeDepartmentDraft } from '../../server/splitter';
import { MeanwhileStore } from '../../server/store';

describe('Meanwhile server end-to-end & acceptance checks', () => {
  it('blocks crisis language before LLM/draft storage, bundles helplines, and logs deduplicated P1 alert without leaking raw text', async () => {
    const store = new MeanwhileStore({
      clock: new VirtualClock(undefined, 'demo'),
      snAdapter: new SnAdapter({ mode: 'mock' }),
    });
    const aisha = store.usersByRef.get('STU-AISHA')!;
    const res = await store.createRequest(
      aisha.id,
      'I do not want to be here anymore and want to die.',
    );
    expect(res.safety_triggered).toBe(true);
    expect(store.shares.size).toBe(0);
    expect(evaluateSafety('want to kill myself').triggered).toBe(true);

    const alerts = store.sn.tasks.filter((t) => t.category === 'critical_alert');
    expect(alerts.length).toBe(1);
    expect(alerts[0].priority).toBe('critical_p1');
    expect(alerts[0].approved_context).not.toContain('want to die');

    // Second safety trigger on same entityId is deduplicated if re-invoked; new source creates cleanly without leaking raw text
    const chkSafety = await store.submitCheckin(
      aisha.id,
      'worse',
      'I want to end my life tonight.',
    );
    expect(chkSafety.safety_triggered).toBe(true);
    const alertsAfter = store.sn.tasks.filter((t) => t.category === 'critical_alert');
    expect(alertsAfter.length).toBe(2);
    expect(alertsAfter[1].approved_context).not.toContain('end my life');
  });

  it('runs complete hero journey: intake -> consent (awaiting_approval) -> adviser approve -> worse check-in -> rescue cascade -> accept -> brief -> audit verify', async () => {
    const store = new MeanwhileStore({
      clock: new VirtualClock(undefined, 'demo'),
      snAdapter: new SnAdapter({ mode: 'mock' }),
    });
    const aisha = store.usersByRef.get('STU-AISHA')!;
    const meera = store.usersByRef.get('STU-MEERA')!;

    // 1. Intake & split
    const intake = await store.createRequest(
      aisha.id,
      'I feel overwhelmed with sleep ahead of next week exam deadline and hostel corridor noise.',
    );
    expect(intake.safety_triggered).toBe(false);
    if (intake.safety_triggered) throw new Error('unexpected');

    const acad = intake.shares.find((s) => s.recipient_code === 'academic')!;
    expect(containsHealthTerms(String(acad.draft_text))).toBe(false);
    expect(String(acad.draft_text).length).toBeLessThanOrEqual(200);
    expect(
      containsHealthTerms(
        sanitizeDepartmentDraft('finance', 'I have severe depression and fee issues'),
      ),
    ).toBe(false);

    // 2. Consent approval holds waitlist in awaiting_approval until adviser approves
    const decisions = intake.shares
      .filter((s) => s.recipient_code !== 'other')
      .map((s) => ({
        share_id: String(s.id),
        decision: (s.recipient_code === 'accommodation' ? 'withhold' : 'approve') as
          'approve' | 'withhold',
      }));
    await store.applyApproval(aisha.id, intake.request_id, decisions);
    expect(store.waitlist.get(aisha.id)?.status).toBe('awaiting_approval');

    // Privacy check: adviser detail omits withheld accommodation share
    const detail = store.getAdviserRequestDetail(intake.request_id) as {
      consent_summary: { withheld_count: number };
      approved_shares: Array<{ recipient_code: string }>;
      smart_actions: {
        join_waitlist: { available: boolean };
        notify_adviser: { active: boolean; active_tasks: number };
        prioritize_slot: { recommended: boolean };
      };
    };
    expect(detail.consent_summary.withheld_count).toBe(1);
    expect(detail.approved_shares.some((s) => s.recipient_code === 'accommodation')).toBe(false);
    expect(detail.smart_actions.join_waitlist.available).toBe(true);
    expect(detail.smart_actions.notify_adviser.active).toBe(true);
    expect(detail.smart_actions.notify_adviser.active_tasks).toBeGreaterThan(0);

    // Adviser approves Aisha onto the counselling waiting list
    const approvedWl = await store.approveWaitlistByAdviser('ADV-MEERA-S', intake.request_id, {
      internalNotes: 'Reviewed approved request wording; added to waitlist.',
    });
    expect(approvedWl.waitlist_status).toBe('waiting');
    expect(store.waitlist.get(aisha.id)?.status).toBe('waiting');

    // Better / Same check-ins never mutate priority or tier
    const sameChk = await store.submitCheckin(aisha.id, 'same', 'Private check-in reflection');
    expect(sameChk.tier).toBe(2);
    expect(store.waitlist.get(aisha.id)?.worse_flag).toBe(false);
    const betterChk = await store.submitCheckin(aisha.id, 'better', 'Slept slightly better');
    expect(betterChk.tier).toBe(2);
    expect(store.waitlist.get(aisha.id)?.adviser_priority).toBe('standard');

    // 3. Advance +7d & submit Worse check-in -> Tier 1 + worse_checkin task
    store.clock.advance(7 * 86400);
    await store.runSchedulerTick();
    const chk = await store.submitCheckin(
      aisha.id,
      'worse',
      'Private check-in note must stay hidden.',
    );
    expect(chk.tier).toBe(1);
    const worseTask = store.sn.tasks.find((t) => t.category === 'worse_checkin');
    expect(worseTask).toBeDefined();
    expect(worseTask!.approved_context).not.toContain('must stay hidden');
    const updatedGuidance = store.getAdviserRequestDetail(intake.request_id) as {
      smart_actions: { prioritize_slot: { recommended: boolean; basis: string | null } };
    };
    expect(updatedGuidance.smart_actions.prioritize_slot).toEqual({
      recommended: true,
      current_priority: 'standard',
      basis: 'worse_checkin',
    });
    await store.setPriorityByAdviser('ADV-MEERA-S', intake.request_id, 'high');
    const reviewedGuidance = store.getAdviserRequestDetail(intake.request_id) as {
      smart_actions: { prioritize_slot: { recommended: boolean } };
    };
    expect(reviewedGuidance.smart_actions.prioritize_slot.recommended).toBe(false);

    const resource = store.supportItems.find((item) => !item.is_placeholder);
    if (!resource) throw new Error('test_resource_not_seeded');
    const resourceResult = store.offerResourceByAdviser('ADV-MEERA-S', intake.request_id, resource);
    expect(resourceResult.offered).toBe(true);
    const resourceNotification = store.notifications.find(
      (item) => item.user_id === aisha.id && item.kind === 'support_resource_offered',
    );
    expect(resourceNotification?.body).toContain(resource.title);
    expect(store.audit.entries().some((entry) => entry.action === 'adviser.resource_offered')).toBe(
      true,
    );

    // Resolving worse_checkin task requires a follow-up note (>=5 chars)
    await expect(
      store.updateAdviserTask('ADV-MEERA-S', worseTask!.task_id, { status: 'resolved' }),
    ).rejects.toThrow('follow_up_note_required_to_resolve');
    const resolvedWorse = await store.updateAdviserTask('ADV-MEERA-S', worseTask!.task_id, {
      status: 'resolved',
      internalNotes: 'Called student and scheduled priority listening check.',
    });
    expect(resolvedWorse.status).toBe('resolved');

    // 4. Release Mon morning slot -> Meera gets depth 1, declines -> Aisha gets depth 2
    const offer1 = store.releaseSlotAndOffer('30000000-0000-0000-0000-000000000001');
    expect(offer1.student_ref).toBe('STU-MEERA');
    const dec = store.declineOrExpireOffer(String(offer1.offer_id), 'declined', meera.id);
    const offer2 = dec.cascade as Record<string, unknown>;
    expect(offer2.student_ref).toBe('STU-AISHA');
    expect(offer2.cascade_depth).toBe(2);

    // 5. Accept offer + concurrent second accept fails cleanly
    const acc1 = store.acceptOffer(aisha.id, String(offer2.offer_id));
    const acc2 = store.acceptOffer(aisha.id, String(offer2.offer_id));
    expect(acc1.ok).toBe(true);
    expect(acc2.ok).toBe(false);
    expect(acc2.error).toBe('offer_expired');

    // 6. Advance to T-48h before slot -> brief generated -> approve brief
    store.clock.advance(2 * 86400);
    await store.runSchedulerTick();
    const brief = Array.from(store.briefs.values()).find((b) => b.user_id === aisha.id);
    expect(brief).toBeDefined();
    const approvedBrief = await store.approveBrief(aisha.id, brief!.id);
    expect(approvedBrief.safety_triggered).toBe(false);
    expect(store.sn.outboundBriefs.length).toBe(1);

    // 7. Verify SHA-256 audit hash chain and zero banned words in UI strings
    const chain = store.audit.verifyChain();
    expect(chain.valid).toBe(true);

    const allUiText = JSON.stringify(STRINGS).toLowerCase();
    for (const banned of ['patient', 'patients', 'risk', 'score']) {
      expect(allUiText).not.toMatch(new RegExp(`\\b${banned}\\b`));
    }
    expect(allUiText).not.toMatch(/\bcases\b/);
  });

  it('supports clarification loop and escalates unanswered department requests after 3 working days', async () => {
    const store = new MeanwhileStore({
      clock: new VirtualClock(undefined, 'demo'),
      snAdapter: new SnAdapter({ mode: 'mock' }),
    });
    const aisha = store.usersByRef.get('STU-AISHA')!;

    const intake = await store.createRequest(
      aisha.id,
      'Feeling overwhelmed ahead of exams and need an assignment deadline extension.',
    );
    if (intake.safety_triggered) throw new Error('unexpected');
    const wbShare = intake.shares.find((s) => s.recipient_code === 'wellbeing')!;
    const acadShare = intake.shares.find((s) => s.recipient_code === 'academic')!;

    await store.applyApproval(aisha.id, intake.request_id, [
      { share_id: String(wbShare.id), decision: 'approve' },
      { share_id: String(acadShare.id), decision: 'approve' },
    ]);

    // Adviser requests clarification on wellbeing share
    const clar = await store.requestClarificationByAdviser(
      'ADV-MEERA-S',
      intake.request_id,
      'Please share preferred callback hours in IST.',
    );
    expect(clar.status).toBe('clarification_requested');

    // Student edits & resubmits updated wording
    await store.applyApproval(aisha.id, intake.request_id, [
      {
        share_id: String(wbShare.id),
        decision: 'approve',
        edited_text: 'Feeling overwhelmed before exams; available weekday afternoons IST.',
      },
    ]);
    await store.approveWaitlistByAdviser('ADV-MEERA-S', intake.request_id, {
      priority: 'high',
      internalNotes: 'Clarification received and approved.',
    });
    expect(store.waitlist.get(aisha.id)?.status).toBe('waiting');
    expect(store.waitlist.get(aisha.id)?.adviser_priority).toBe('high');

    // Advance virtual clock past 3 working days with no academic dept response -> escalates to adviser queue
    const due = addWorkingDays(store.clock.now(), 3);
    const deltaSecs = Math.ceil((due.getTime() - store.clock.now().getTime()) / 1000) + 60;
    store.clock.advance(deltaSecs);
    const tick = await store.runSchedulerTick();
    expect(tick.shares_escalated).toBeGreaterThanOrEqual(1);
    const deptTask = store.sn.tasks.find(
      (t) => t.category === 'dept_followup' && t.share_id === String(acadShare.id),
    );
    expect(deptTask).toBeDefined();
    expect(store.shares.get(String(acadShare.id))?.status).toBe('escalated');
  });

  it('enforces HTTP RBAC: students receive 403 on /api/adviser/* while ADV-MEERA-S succeeds', async () => {
    const { app, store } = createMeanwhileServer();
    store.seed();
    const server = app.listen(0);
    try {
      const port = (server.address() as AddressInfo).port;
      const base = `http://127.0.0.1:${port}/api`;

      const profilesRes = await fetch(`${base}/auth/profiles`);
      const profilesBody = (await profilesRes.json()) as {
        profiles: Array<{ student_ref: string; role: string }>;
      };
      expect(profilesBody.profiles.some((profile) => profile.student_ref === 'STU-AISHA')).toBe(true);
      expect(profilesBody.profiles.some((profile) => profile.role === 'adviser')).toBe(true);

      const noImplicitProfile = await fetch(`${base}/auth/mock-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      expect(noImplicitProfile.status).toBe(404);

      const stuLogin = await fetch(`${base}/auth/mock-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ student_ref: 'STU-AISHA' }),
      });
      const stuJson = (await stuLogin.json()) as { access_token: string };

      const advLogin = await fetch(`${base}/auth/mock-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ student_ref: 'ADV-MEERA-S' }),
      });
      const advJson = (await advLogin.json()) as {
        access_token: string;
        user: { role: string };
      };
      expect(advJson.user.role).toBe('adviser');

      const forbiddenRes = await fetch(`${base}/adviser/queue`, {
        headers: { Authorization: `Bearer ${stuJson.access_token}` },
      });
      expect(forbiddenRes.status).toBe(403);
      const forbiddenScheduleRes = await fetch(`${base}/adviser/slots`, {
        headers: { Authorization: `Bearer ${stuJson.access_token}` },
      });
      expect(forbiddenScheduleRes.status).toBe(403);
      const forbiddenDirectoryRes = await fetch(`${base}/adviser/support-items`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${stuJson.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      });
      expect(forbiddenDirectoryRes.status).toBe(403);
      const forbiddenResourceOffer = await fetch(
        `${base}/adviser/requests/not-a-request/offer-resource`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${stuJson.access_token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ support_item_id: 'any-item' }),
        },
      );
      expect(forbiddenResourceOffer.status).toBe(403);

      const allowedRes = await fetch(`${base}/adviser/queue`, {
        headers: { Authorization: `Bearer ${advJson.access_token}` },
      });
      expect(allowedRes.status).toBe(200);
      const queueBody = (await allowedRes.json()) as { counts: Record<string, number> };
      expect(queueBody.counts).toBeDefined();

      // Seed adviser samples, then verify authenticated adviser HTTP endpoints mutate cleanly
      await store.seedAdviserDemoSamples();
      const populatedRes = await fetch(`${base}/adviser/queue`, {
        headers: { Authorization: `Bearer ${advJson.access_token}` },
      });
      const populated = (await populatedRes.json()) as {
        tasks: Array<{ task_id: string; category: string; request_id?: string | null }>;
      };
      const wlTask = populated.tasks.find((t) => t.category === 'waitlist_review')!;
      expect(wlTask.request_id).toBeTruthy();

      const detailRes = await fetch(`${base}/adviser/requests/${wlTask.request_id}`, {
        headers: { Authorization: `Bearer ${advJson.access_token}` },
      });
      expect(detailRes.status).toBe(200);
      const detailBody = (await detailRes.json()) as {
        smart_actions: {
          join_waitlist: { available: boolean; basis: string | null };
          offer_resources: { available: boolean };
        };
      };
      expect(detailBody.smart_actions.join_waitlist).toEqual({
        available: true,
        basis: 'approved_wellbeing_share',
      });
      expect(detailBody.smart_actions.offer_resources.available).toBe(true);

      const resource = store.supportItems.find((item) => !item.is_placeholder);
      if (!resource) throw new Error('test_resource_not_seeded');
      const offerResourceRes = await fetch(
        `${base}/adviser/requests/${wlTask.request_id}/offer-resource`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${advJson.access_token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ support_item_id: resource.id }),
        },
      );
      expect(offerResourceRes.status).toBe(200);
      expect(
        store.notifications.some(
          (item) =>
            item.kind === 'support_resource_offered' && item.body.includes(resource.title),
        ),
      ).toBe(true);

      const approveRes = await fetch(
        `${base}/adviser/requests/${wlTask.request_id}/approve-waitlist`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${advJson.access_token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            priority: 'high',
            internal_notes: 'Approved via adviser portal.',
          }),
        },
      );
      expect(approveRes.status).toBe(200);
      const approvedBody = (await approveRes.json()) as { waitlist_status: string };
      expect(approvedBody.waitlist_status).toBe('waiting');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('seeds adviser demo sample queue across all categories without leaking withheld or private text', async () => {
    const store = new MeanwhileStore({
      clock: new VirtualClock(undefined, 'demo'),
      snAdapter: new SnAdapter({ mode: 'mock' }),
    });
    const q = (await store.seedAdviserDemoSamples()) as {
      counts: Record<string, number>;
      tasks: Array<{
        category: string;
        student_ref: string;
        request_id?: string | null;
        approved_context?: string;
      }>;
    };
    expect(q.counts.critical_alerts).toBe(1);
    expect(q.counts.awaiting_waitlist).toBe(1);
    expect(q.counts.worse_checkins).toBe(1);
    expect(q.counts.dept_followups).toBe(1);

    const waitlistTask = q.tasks.find((t) => t.category === 'waitlist_review');
    expect(waitlistTask?.student_ref).toBe('STU-ANANYA');
    const detail = store.getAdviserRequestDetail(String(waitlistTask!.request_id)) as {
      consent_summary: { withheld_count: number };
      approved_shares: Array<{ recipient_code: string }>;
    };
    expect(detail.consent_summary.withheld_count).toBe(1);
    expect(detail.approved_shares.some((s) => s.recipient_code === 'accommodation')).toBe(false);

    const worseTask = q.tasks.find((t) => t.category === 'worse_checkin');
    expect(worseTask?.student_ref).toBe('STU-ROHAN');
    expect(worseTask?.approved_context).not.toContain('confidential');
  });
});
