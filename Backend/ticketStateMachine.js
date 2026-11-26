/**
 * Explicit Ticket Lifecycle State Machine (Single Source of Truth)
 * States: reported (1) -> clustered (2) -> prioritized (3) -> assigned (4) -> resolved (5) -> verified (6)
 */

export const TICKET_STAGES = [
  { status: 'reported', step: 1, label: 'Reported' },
  { status: 'clustered', step: 2, label: 'Clustered' },
  { status: 'prioritized', step: 3, label: 'Prioritized' },
  { status: 'assigned', step: 4, label: 'Assigned' },
  { status: 'resolved', step: 5, label: 'Resolved' },
  { status: 'verified', step: 6, label: 'Citizen Verified' }
];

export const STATUS_TO_STEP = Object.fromEntries(TICKET_STAGES.map(s => [s.status, s.step]));
export const STEP_TO_STATUS = Object.fromEntries(TICKET_STAGES.map(s => [s.step, s.status]));

export const TICKET_TRANSITIONS = {
  reported: { PROGRESS: 'clustered' },
  clustered: { PROGRESS: 'prioritized' },
  prioritized: { PROGRESS: 'assigned' },
  assigned: { PROGRESS: 'resolved' },
  resolved: {
    VERIFY_CONFIRM: 'verified',
    VERIFY_DISPUTE: 'assigned'
  },
  verified: {}
};

/**
 * Resolve canonical current status from a ticket object.
 * @param {object} ticket
 * @returns {string}
 */
export function getTicketStatus(ticket) {
  if (ticket?.status && STATUS_TO_STEP[ticket.status]) {
    return ticket.status;
  }
  if (ticket?.statusStep && STEP_TO_STATUS[ticket.statusStep]) {
    return STEP_TO_STATUS[ticket.statusStep];
  }
  return 'reported';
}

/**
 * Validate and compute next state for a ticket transition event.
 * @param {object} ticket
 * @param {'PROGRESS'|'VERIFY_CONFIRM'|'VERIFY_DISPUTE'} event
 * @returns {{ ok: boolean, nextStatus?: string, nextStep?: number, error?: string }}
 */
export function transitionTicket(ticket, event) {
  const currentStatus = getTicketStatus(ticket);
  const allowed = TICKET_TRANSITIONS[currentStatus] || {};
  const nextStatus = allowed[event];

  if (!nextStatus) {
    return {
      ok: false,
      error: `Invalid transition '${event}' from ticket state '${currentStatus}' (Stage ${STATUS_TO_STEP[currentStatus]}).`
    };
  }

  return {
    ok: true,
    nextStatus,
    nextStep: STATUS_TO_STEP[nextStatus]
  };
}
