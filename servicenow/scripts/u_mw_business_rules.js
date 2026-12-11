// ServiceNow Business Rules: u_mw_request & u_mw_task
// 1) Enforces mandatory u_decline_reason and emits cursor-ordered u_mw_event rows.
// 2) Enforces x_mw.adviser role guard on waitlist approval / priority / clarification transitions.
// 3) Deduplicates P1 critical alerts via u_trigger_key and enforces resolution notes.

(function executeRequestRule(current, previous /*null when async*/) {
  if (current.u_state == 'declined' && (!current.u_decline_reason || String(current.u_decline_reason).trim().length < 5)) {
    gs.addErrorMessage('A clear decline reason (minimum 5 characters) is required before declining a student request.');
    current.setAbortAction(true);
    return;
  }

  if (
    (current.u_waitlist_status.changesTo('waiting') ||
      current.u_priority.changesTo('high') ||
      current.u_state.changesTo('clarification_requested')) &&
    !gs.hasRole('x_mw.adviser') &&
    !gs.hasRole('x_mw.integration')
  ) {
    gs.addErrorMessage('Only a Wellbeing Adviser (x_mw.adviser) can approve waitlist entry, set priority, or request clarification.');
    current.setAbortAction(true);
    return;
  }

  if (current.u_state.changesTo('clarification_requested') && (!current.u_clarification_note || String(current.u_clarification_note).trim().length < 5)) {
    gs.addErrorMessage('Please add a brief clarification prompt for the student (minimum 5 characters).');
    current.setAbortAction(true);
    return;
  }

  if (current.u_state.changesTo('declined')) {
    var declinedEvt = new GlideRecord('u_mw_event');
    declinedEvt.initialize();
    declinedEvt.u_event_type = 'declined_side_request';
    declinedEvt.u_payload_json = JSON.stringify({
      share_sys_id: current.getUniqueValue(),
      student_ref: String(current.u_student_ref),
      recipient: String(current.u_recipient),
      decline_reason: String(current.u_decline_reason)
    });
    declinedEvt.insert();
  }

  if (current.u_waitlist_status.changesTo('waiting')) {
    var approvedEvt = new GlideRecord('u_mw_event');
    approvedEvt.initialize();
    approvedEvt.u_event_type = 'waitlist_approved';
    approvedEvt.u_payload_json = JSON.stringify({
      request_sys_id: current.getUniqueValue(),
      student_ref: String(current.u_student_ref),
      priority: String(current.u_priority || 'standard')
    });
    approvedEvt.insert();
  }

  if (current.u_state.changesTo('clarification_requested')) {
    var clarEvt = new GlideRecord('u_mw_event');
    clarEvt.initialize();
    clarEvt.u_event_type = 'clarification_requested';
    clarEvt.u_payload_json = JSON.stringify({
      request_sys_id: current.getUniqueValue(),
      student_ref: String(current.u_student_ref),
      clarification_note: String(current.u_clarification_note)
    });
    clarEvt.insert();
  }
})(current, previous);

// Before Insert/Update on u_mw_task
function executeTaskRule(current, previous) {
  if (current.isNewRecord() && current.u_trigger_key) {
    var existing = new GlideRecord('u_mw_task');
    existing.addQuery('u_trigger_key', String(current.u_trigger_key));
    existing.setLimit(1);
    existing.query();
    if (existing.next()) {
      gs.addInfoMessage('Duplicate trigger detected; reusing existing task ' + existing.u_task_id);
      current.setAbortAction(true);
      return;
    }
  }

  if (current.u_status.changesTo('resolved') && !gs.hasRole('x_mw.adviser') && !gs.hasRole('x_mw.integration')) {
    gs.addErrorMessage('Only a Wellbeing Adviser (x_mw.adviser) can resolve adviser follow-up tasks.');
    current.setAbortAction(true);
    return;
  }

  if (
    current.u_status.changesTo('resolved') &&
    (current.u_category == 'critical_alert' || current.u_category == 'worse_checkin') &&
    (!current.u_internal_notes || String(current.u_internal_notes).trim().length < 5)
  ) {
    gs.addErrorMessage('Please record a brief internal follow-up note (minimum 5 characters) before resolving.');
    current.setAbortAction(true);
  }
}
