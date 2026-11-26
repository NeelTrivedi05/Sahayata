"""The issue lifecycle as one explicit state machine.

Every status change in the system goes through :func:`apply`. It is pure: it gets the
current status, the action, and facts about the actor, and returns the next status or
raises :class:`TransitionError`. The service layer persists the result and appends an
``issue_events`` row, so the history of every issue is complete and auditable.

Happy path:   open -> assigned -> in_progress -> resolved -> verified
Reopen loop:  resolved -(dispute | reject_fix)-> reopened -(assign | start)-> ...
Closure:      resolved -(confirm | approve_fix | auto_verify)-> verified
Spam / invalid: open | assigned | reopened -(reject)-> rejected -(restore)-> open

Clustering and prioritising are not states: they happen automatically on every report.
"""

from dataclasses import dataclass
from enum import StrEnum


class IssueStatus(StrEnum):
    OPEN = "open"
    ASSIGNED = "assigned"
    IN_PROGRESS = "in_progress"
    RESOLVED = "resolved"
    VERIFIED = "verified"
    REOPENED = "reopened"
    REJECTED = "rejected"


TERMINAL: frozenset[IssueStatus] = frozenset({IssueStatus.VERIFIED, IssueStatus.REJECTED})
ACTIVE: frozenset[IssueStatus] = frozenset(set(IssueStatus) - TERMINAL)


class Role(StrEnum):
    CITIZEN = "citizen"
    ENGINEER = "engineer"
    OFFICER = "officer"
    ADMIN = "admin"
    SYSTEM = "system"  # background jobs, never a user account


STAFF: frozenset[Role] = frozenset({Role.ENGINEER, Role.OFFICER, Role.ADMIN})


class Action(StrEnum):
    ASSIGN = "assign"
    START = "start"
    RESOLVE = "resolve"
    CONFIRM = "confirm"
    DISPUTE = "dispute"
    APPROVE_FIX = "approve_fix"
    REJECT_FIX = "reject_fix"
    AUTO_VERIFY = "auto_verify"
    REJECT = "reject"
    RESTORE = "restore"


class Guard(StrEnum):
    """Extra conditions beyond role, checked against :class:`Actor`."""

    NONE = "none"
    ASSIGNEE = "assignee"  # actor must be the engineer the issue is assigned to
    REPORTER = "reporter"  # actor must have filed a (non-held) report on this issue


@dataclass(frozen=True)
class Transition:
    action: Action
    sources: frozenset[IssueStatus]
    target: IssueStatus
    roles: frozenset[Role]
    guard: Guard = Guard.NONE


def _t(
    action: Action,
    sources: set[IssueStatus],
    target: IssueStatus,
    roles: set[Role],
    guard: Guard = Guard.NONE,
) -> Transition:
    return Transition(action, frozenset(sources), target, frozenset(roles), guard)


S = IssueStatus
_MANAGERS = {Role.OFFICER, Role.ADMIN}

TRANSITIONS: tuple[Transition, ...] = (
    _t(Action.ASSIGN, {S.OPEN, S.ASSIGNED, S.REOPENED}, S.ASSIGNED, _MANAGERS),
    _t(Action.START, {S.ASSIGNED, S.REOPENED}, S.IN_PROGRESS, {Role.ENGINEER}, Guard.ASSIGNEE),
    _t(Action.RESOLVE, {S.IN_PROGRESS}, S.RESOLVED, {Role.ENGINEER}, Guard.ASSIGNEE),
    _t(Action.CONFIRM, {S.RESOLVED}, S.VERIFIED, {Role.CITIZEN}, Guard.REPORTER),
    _t(Action.DISPUTE, {S.RESOLVED}, S.REOPENED, {Role.CITIZEN}, Guard.REPORTER),
    _t(Action.APPROVE_FIX, {S.RESOLVED}, S.VERIFIED, _MANAGERS),
    _t(Action.REJECT_FIX, {S.RESOLVED}, S.REOPENED, _MANAGERS),
    _t(Action.AUTO_VERIFY, {S.RESOLVED}, S.VERIFIED, {Role.SYSTEM}),
    _t(Action.REJECT, {S.OPEN, S.ASSIGNED, S.REOPENED}, S.REJECTED, _MANAGERS),
    _t(Action.RESTORE, {S.REJECTED}, S.OPEN, _MANAGERS),
)

_BY_ACTION: dict[Action, Transition] = {t.action: t for t in TRANSITIONS}


@dataclass(frozen=True)
class Actor:
    role: Role
    is_assignee: bool = False
    is_reporter: bool = False


class TransitionError(Exception):
    """Raised when an action is not allowed. ``code`` is stable and safe to show clients."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def transition_for(action: Action) -> Transition:
    return _BY_ACTION[action]


def apply(status: IssueStatus, action: Action, actor: Actor) -> IssueStatus:
    """Return the next status, or raise :class:`TransitionError` explaining why not."""
    t = _BY_ACTION[action]
    if status not in t.sources:
        raise TransitionError(
            "invalid_transition", f"Cannot {action.value} an issue that is {status.value}."
        )
    if actor.role not in t.roles:
        raise TransitionError("forbidden", f"A {actor.role.value} cannot {action.value} issues.")
    if t.guard is Guard.ASSIGNEE and not actor.is_assignee:
        raise TransitionError("not_assignee", "Only the assigned engineer can do this.")
    if t.guard is Guard.REPORTER and not actor.is_reporter:
        raise TransitionError("not_reporter", "Only citizens who reported this issue can do this.")
    return t.target


def allowed_actions(status: IssueStatus, actor: Actor) -> list[Action]:
    """Actions this actor may take right now; drives which buttons the UI shows."""
    result: list[Action] = []
    for t in TRANSITIONS:
        try:
            apply(status, t.action, actor)
        except TransitionError:
            continue
        result.append(t.action)
    return result
