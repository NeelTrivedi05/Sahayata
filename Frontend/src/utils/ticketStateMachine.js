/**
 * Frontend Explicit Ticket Lifecycle State Machine
 * Mirrors Backend/ticketStateMachine.js and Backend/ticket_state_machine.py.
 */

export const TICKET_STAGES = [
  { status: 'reported', num: 1, label: 'Reported' },
  { status: 'clustered', num: 2, label: 'Clustered' },
  { status: 'prioritized', num: 3, label: 'Prioritized' },
  { status: 'assigned', num: 4, label: 'Assigned' },
  { status: 'resolved', num: 5, label: 'Resolved' },
  { status: 'verified', num: 6, label: 'Citizen Verified' }
];

export const STATUS_TO_STEP = Object.fromEntries(TICKET_STAGES.map(s => [s.status, s.num]));
export const STEP_TO_STATUS = Object.fromEntries(TICKET_STAGES.map(s => [s.num, s.status]));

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

export function getTicketStatus(ticket) {
  if (ticket?.status && STATUS_TO_STEP[ticket.status]) {
    return ticket.status;
  }
  if (ticket?.statusStep && STEP_TO_STATUS[ticket.statusStep]) {
    return STEP_TO_STATUS[ticket.statusStep];
  }
  return 'reported';
}

export function transitionTicket(ticket, event) {
  const currentStatus = getTicketStatus(ticket);
  const nextStatus = TICKET_TRANSITIONS[currentStatus]?.[event];
  if (!nextStatus) {
    return {
      ok: false,
      error: `Invalid transition '${event}' from '${currentStatus}'`
    };
  }
  return {
    ok: true,
    nextStatus,
    nextStep: STATUS_TO_STEP[nextStatus]
  };
}
