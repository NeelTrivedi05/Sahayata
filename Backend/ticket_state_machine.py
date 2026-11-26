"""
Explicit Ticket Lifecycle State Machine (Single Source of Truth for FastAPI)
States: reported (1) -> clustered (2) -> prioritized (3) -> assigned (4) -> resolved (5) -> verified (6)
"""

from typing import Dict, Any, Optional, Tuple

TICKET_STAGES = [
    {"status": "reported", "step": 1, "label": "Reported"},
    {"status": "clustered", "step": 2, "label": "Clustered"},
    {"status": "prioritized", "step": 3, "label": "Prioritized"},
    {"status": "assigned", "step": 4, "label": "Assigned"},
    {"status": "resolved", "step": 5, "label": "Resolved"},
    {"status": "verified", "step": 6, "label": "Citizen Verified"},
]

STATUS_TO_STEP: Dict[str, int] = {s["status"]: s["step"] for s in TICKET_STAGES}
STEP_TO_STATUS: Dict[int, str] = {s["step"]: s["status"] for s in TICKET_STAGES}

TICKET_TRANSITIONS: Dict[str, Dict[str, str]] = {
    "reported": {"PROGRESS": "clustered"},
    "clustered": {"PROGRESS": "prioritized"},
    "prioritized": {"PROGRESS": "assigned"},
    "assigned": {"PROGRESS": "resolved"},
    "resolved": {
        "VERIFY_CONFIRM": "verified",
        "VERIFY_DISPUTE": "assigned",
    },
    "verified": {},
}


def get_ticket_status(ticket: Dict[str, Any]) -> str:
    status = ticket.get("status")
    if isinstance(status, str) and status in STATUS_TO_STEP:
        return status
    step = ticket.get("statusStep")
    if isinstance(step, int) and step in STEP_TO_STATUS:
        return STEP_TO_STATUS[step]
    return "reported"


def transition_ticket(
    ticket: Dict[str, Any],
    event: str,
    requested_step: Optional[int] = None,
    requested_status: Optional[str] = None,
) -> Tuple[bool, Optional[str], Optional[int], Optional[str]]:
    """
    Validate and compute next (status, statusStep) for a ticket event.
    Returns (ok, next_status, next_step, error_message).
    """
    current_status = get_ticket_status(ticket)
    allowed = TICKET_TRANSITIONS.get(current_status, {})
    next_status = allowed.get(event)

    if not next_status:
        return (
            False,
            None,
            None,
            f"Invalid transition '{event}' from ticket state '{current_status}' (Stage {STATUS_TO_STEP[current_status]}).",
        )

    next_step = STATUS_TO_STEP[next_status]

    if requested_step is not None and requested_step != next_step:
        return (
            False,
            None,
            None,
            f"Invalid target statusStep {requested_step} from '{current_status}'; expected {next_step} ('{next_status}').",
        )

    if requested_status is not None and requested_status != next_status:
        return (
            False,
            None,
            None,
            f"Invalid target status '{requested_status}' from '{current_status}'; expected '{next_status}'.",
        )

    return True, next_status, next_step, None
