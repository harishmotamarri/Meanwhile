// ServiceNow UI Actions (Server-Side) for x_mw.adviser Workspace
// Attach to u_mw_request and u_mw_task forms in ServiceNow Studio / Update Set.

// UI Action 1: Approve onto Counselling Waitlist (u_mw_request)
function xMwApproveWaitlist() {
  if (!gs.hasRole('x_mw.adviser')) {
    gs.addErrorMessage('Access denied: requires Wellbeing Adviser role (x_mw.adviser).');
    return;
  }
  current.u_waitlist_status = 'waiting';
  current.u_state = 'approved';
  current.update();

  var task = new GlideRecord('u_mw_task');
  task.addQuery('u_student_ref', current.u_student_ref);
  task.addQuery('u_category', 'waitlist_review');
  task.addQuery('u_status', '!=', 'resolved');
  task.query();
  while (task.next()) {
    task.u_status = 'resolved';
    task.u_resolved_at = new GlideDateTime();
    task.update();
  }
  gs.addInfoMessage('Student ' + current.u_student_ref + ' approved onto the counselling waitlist.');
}

// UI Action 2: Mark High Priority (u_mw_request)
function xMwMarkHighPriority() {
  if (!gs.hasRole('x_mw.adviser')) {
    gs.addErrorMessage('Access denied: requires Wellbeing Adviser role (x_mw.adviser).');
    return;
  }
  current.u_priority = 'high';
  current.update();

  var evt = new GlideRecord('u_mw_event');
  evt.initialize();
  evt.u_event_type = 'priority_updated';
  evt.u_payload_json = JSON.stringify({
    request_sys_id: current.getUniqueValue(),
    student_ref: String(current.u_student_ref),
    priority: 'high'
  });
  evt.insert();
  gs.addInfoMessage('Waitlist priority marked High for ' + current.u_student_ref + '.');
}

// UI Action 3: Return for Clarification (u_mw_request)
function xMwReturnClarification() {
  if (!gs.hasRole('x_mw.adviser')) {
    gs.addErrorMessage('Access denied: requires Wellbeing Adviser role (x_mw.adviser).');
    return;
  }
  if (!current.u_clarification_note || String(current.u_clarification_note).trim().length < 5) {
    gs.addErrorMessage('Enter a clarification message for the student before returning the request.');
    return;
  }
  current.u_state = 'clarification_requested';
  current.update();
  gs.addInfoMessage('Returned to ' + current.u_student_ref + ' for student clarification.');
}

// UI Action 4: Acknowledge Critical Alert (u_mw_task)
function xMwAcknowledgeCriticalAlert() {
  if (!gs.hasRole('x_mw.adviser')) {
    gs.addErrorMessage('Access denied: requires Wellbeing Adviser role (x_mw.adviser).');
    return;
  }
  current.u_status = 'in_progress';
  current.u_acknowledged_at = new GlideDateTime();
  current.u_assigned_adviser = gs.getUserName();
  current.update();
  gs.addInfoMessage('Critical P1 alert acknowledged.');
}

// UI Action 5: Resolve Follow-up Task (u_mw_task)
function xMwResolveAdviserTask() {
  if (!gs.hasRole('x_mw.adviser')) {
    gs.addErrorMessage('Access denied: requires Wellbeing Adviser role (x_mw.adviser).');
    return;
  }
  current.u_status = 'resolved';
  current.u_resolved_at = new GlideDateTime();
  current.update();
  gs.addInfoMessage('Adviser follow-up task resolved.');
}
